import { useState } from "react";
import {
    parseReviewFile,
    reviewFileWithRulings,
    type ReviewPosition,
    type ReviewRuling,
} from "@convex/gre/ai/playbook/reviewFile";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import PlaybookReviewDetail from "./playbook-review-detail";
import PlaybookReviewRow from "./playbook-review-row";
import { ruledFileName } from "./playbook-review-model";

type Loaded = {
    name: string;
    text: string;
    positions: ReviewPosition[];
};

/**
 * Read a Playbook owner sample on the real board (issue #11779, ADR 0187
 * Decision 5): upload the markdown `playbook:synthetic report` writes, open
 * each Synthetic Verdict on the disagreement review's board, rule on it, and
 * download the file with the rulings written in — it goes back to the
 * Playbook.
 *
 * Tolaria is only the means: the file is read in the browser, the board is
 * built by the stateless admin query the disagreement review uses, and the
 * rulings live in this page until downloaded. Nothing is stored. A file
 * ruled in part resumes when uploaded again.
 */
export default function PlaybookReviewPanel() {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [rulings, setRulings] = useState<Map<string, ReviewRuling>>(
        new Map()
    );
    const [error, setError] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);

    async function load(file: File) {
        setError(null);
        setOpenId(null);
        const text = await file.text();
        try {
            const parsed = parseReviewFile(text);
            setLoaded({ name: file.name, text, positions: parsed.positions });
            setRulings(parsed.rulings);
        } catch (cause) {
            setLoaded(null);
            setRulings(new Map());
            setError(
                cause instanceof Error ? cause.message : "Unreadable file"
            );
        }
    }

    function rule(ruling: ReviewRuling) {
        setRulings((prev) => new Map(prev).set(ruling.positionId, ruling));
    }

    function download() {
        if (loaded === null) return;
        const blob = new Blob([reviewFileWithRulings(loaded.text, rulings)], {
            type: "text/markdown",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = ruledFileName(loaded.name);
        a.click();
        URL.revokeObjectURL(url);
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
                        <input
                            type="file"
                            accept="text/markdown,.md"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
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
                            const next = positions
                                .slice(openAt + 1)
                                .find((p) => !rulings.has(p.positionId));
                            setOpenId(next?.positionId ?? null);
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
