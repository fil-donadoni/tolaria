import { useState } from "react";
import {
    parseReviewFile,
    reviewFileWithRulings,
    type ReviewRuling,
} from "@convex/playbookReviewFile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import PlaybookReviewDetail from "./playbook-review-detail";
import PlaybookReviewRow from "./playbook-review-row";
import { downloadTextFile } from "@/lib/downloadTextFile";
import {
    clearSavedReview,
    readSavedReview,
    saveReview,
} from "@/lib/playbookReviewStore";
import {
    nextUnruledId,
    ruledFileName,
    type ReviewUpload,
} from "./playbook-review-model";

/**
 * Read a Playbook owner sample on the real board (issue #11779, ADR 0187
 * Decision 5): upload the markdown `playbook:synthetic report` writes, open
 * each Synthetic Verdict on the disagreement review's board, rule on it, and
 * download the file with the rulings written in — it goes back to the
 * Playbook.
 *
 * Tolaria is only the means: the file is read in the browser, the board is
 * built by the stateless admin query the disagreement review uses, and the
 * rulings live in this page — and in this browser's `localStorage`, so a
 * reload or a laptop gone to sleep resumes the review (issue #11837). Nothing
 * is stored in Convex. A file ruled in part also resumes when uploaded again;
 * loading another file replaces the review this browser kept.
 */
export default function PlaybookReviewPanel() {
    const [restored] = useState(restoreSavedReview);
    const [loaded, setLoaded] = useState<ReviewUpload | null>(
        restored?.upload ?? null
    );
    const [rulings, setRulings] = useState<Map<string, ReviewRuling>>(
        restored?.rulings ?? new Map()
    );
    const [resumed, setResumed] = useState(restored !== null);
    const [saveFailed, setSaveFailed] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);

    // Every change is kept in this browser as it is made: a ruling is never
    // only in page state.
    function keep(
        upload: ReviewUpload,
        next: Map<string, ReviewRuling>
    ): boolean {
        const saved = saveReview({
            name: upload.name,
            text: reviewFileWithRulings(upload.text, next),
        });
        setSaveFailed(!saved);
        return saved;
    }

    async function load(file: File) {
        setError(null);
        setOpenId(null);
        setResumed(false);
        try {
            const text = (await file.text()).replace(/\r\n/g, "\n");
            const parsed = parseReviewFile(text);
            const upload = {
                name: file.name,
                text,
                positions: parsed.positions,
            };
            setLoaded(upload);
            setRulings(parsed.rulings);
            // A copy of another file must not resume in this one's place.
            if (!keep(upload, parsed.rulings)) clearSavedReview();
        } catch (cause) {
            setLoaded(null);
            setRulings(new Map());
            setError(
                cause instanceof Error ? cause.message : "Unreadable file"
            );
        }
    }

    function forget() {
        clearSavedReview();
        setLoaded(null);
        setRulings(new Map());
        setResumed(false);
        setSaveFailed(false);
        setOpenId(null);
    }

    function rule(ruling: ReviewRuling) {
        const next = new Map(rulings).set(ruling.positionId, ruling);
        setRulings(next);
        if (loaded !== null) keep(loaded, next);
    }

    function download() {
        if (loaded === null) return;
        downloadTextFile(
            ruledFileName(loaded.name),
            reviewFileWithRulings(loaded.text, rulings),
            "text/markdown"
        );
    }

    const positions = loaded?.positions ?? [];
    const openAt = positions.findIndex((p) => p.positionId === openId);
    const open = openAt >= 0 ? positions[openAt] : null;

    return (
        <Panel>
            <PanelHeader
                title="Playbook review"
                subtitle={
                    loaded === null
                        ? "Load an owner sample from playbook:synthetic report"
                        : `${positions.length} Synthetic Verdicts · ${rulings.size} ruled · ${loaded.name}`
                }
            />
            <PanelBody className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end gap-3">
                    <label className="flex flex-col gap-1 text-sm text-text">
                        Owner sample (the owner-sample.md of a run)
                        <Input
                            type="file"
                            accept="text/markdown,.md"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                // Cleared, so the same file can be chosen again.
                                event.target.value = "";
                                if (file) void load(file);
                            }}
                            className="text-sm"
                        />
                    </label>
                    {loaded !== null && (
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={download}
                        >
                            Download with my rulings
                        </Button>
                    )}
                </div>
                {resumed && loaded !== null && (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-text">
                        <span>
                            Resumed from this browser: {loaded.name},{" "}
                            {rulings.size} of {positions.length} ruled.
                        </span>
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={forget}
                        >
                            Clear saved review
                        </Button>
                    </div>
                )}
                {saveFailed && (
                    <p className="text-sm text-danger-strong">
                        This browser could not keep the review: download it to
                        keep your rulings.
                    </p>
                )}
                {error && (
                    <p className="break-words text-sm text-danger-strong">
                        {error}
                    </p>
                )}
                {open !== null ? (
                    <PlaybookReviewDetail
                        key={open.positionId}
                        position={open}
                        ruling={rulings.get(open.positionId)}
                        onRule={(r) => {
                            rule(r);
                            setOpenId(
                                nextUnruledId(
                                    positions,
                                    openAt,
                                    (id) =>
                                        id !== r.positionId && rulings.has(id)
                                )
                            );
                        }}
                        onBack={() => setOpenId(null)}
                    />
                ) : (
                    loaded !== null && (
                        <ul className="flex flex-col gap-2">
                            {positions.map((p, i) => (
                                <PlaybookReviewRow
                                    key={p.positionId}
                                    index={i}
                                    position={p}
                                    ruling={rulings.get(p.positionId)}
                                    onOpen={() => setOpenId(p.positionId)}
                                />
                            ))}
                        </ul>
                    )
                )}
            </PanelBody>
        </Panel>
    );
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
