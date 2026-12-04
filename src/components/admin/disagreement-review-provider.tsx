import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import { useAction } from "convex/react";
import { api } from "@convex/_generated/api";
import type { ReviewVerdict } from "@convex/verdictReview";
import {
    DISAGREEMENTS_STORAGE_KEY,
    DisagreementReviewContext,
    readStoredDisagreements,
    type DisagreementReview,
    type LoadedDisagreements,
} from "~/hooks/useDisagreementReview";
import { loadJudgeResult } from "./verdict-review-model";

type Opened =
    | { ok: true; verdicts: Map<string, ReviewVerdict> }
    | { ok: false; error: string };

/** Open the named Verdicts from the store (one action), or say why not. */
async function openedVerdicts(
    openVerdicts: (args: { verdictIds: string[] }) => Promise<unknown>,
    verdictIds: string[]
): Promise<Opened> {
    try {
        const out = (await openVerdicts({ verdictIds })) as {
            verdicts: ReviewVerdict[];
        };
        return {
            ok: true,
            verdicts: new Map(out.verdicts.map((v) => [v.verdictId, v])),
        };
    } catch (cause) {
        return {
            ok: false,
            error:
                cause instanceof Error
                    ? cause.message
                    : "Could not open the Verdicts",
        };
    }
}

const sessionStore = (): Storage | undefined =>
    typeof window === "undefined" ? undefined : window.sessionStorage;

/**
 * Holds the disagreement review across `/admin/verdicts` and
 * `/admin/verdicts/$verdictId` (PRD issue #11330): the loaded file's
 * disagreements, the Verdicts opened for them, and the last ruling's notice.
 *
 * The file is read in the browser and never uploaded: only the Verdict ids
 * it names go to the server, which opens them from the Verdict Store in one
 * action. Its disagreements are kept in this tab's session storage, so a
 * reload or a link to one disagreement reopens them without the file.
 */
export default function DisagreementReviewProvider({
    children,
}: {
    children: ReactNode;
}) {
    const openVerdicts = useAction(
        api.verdictReviewActions.disagreementVerdicts
    );
    const [loaded, setLoaded] = useState<LoadedDisagreements | null>(() =>
        readStoredDisagreements(sessionStore())
    );
    const [verdicts, setVerdicts] = useState<Map<string, ReviewVerdict>>(
        () => new Map()
    );
    // Restored disagreements are opened on mount: loading from the start.
    const [loading, setLoading] = useState(() => loaded !== null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const apply = useCallback((opened: Opened) => {
        if (opened.ok) setVerdicts(opened.verdicts);
        else setError(opened.error);
        setLoading(false);
    }, []);

    // A restored session reopens its Verdicts once (`loading` starts raised).
    const [restored] = useState(loaded);
    useEffect(() => {
        if (restored === null) return;
        void openedVerdicts(
            openVerdicts,
            restored.disagreements.map((d) => d.verdictId)
        ).then(apply);
    }, [restored, openVerdicts, apply]);

    const load = useCallback(
        async (file: File) => {
            setError(null);
            setNotice(null);
            const result = loadJudgeResult(await file.text());
            if (!result.ok) {
                setLoaded(null);
                setVerdicts(new Map());
                sessionStore()?.removeItem(DISAGREEMENTS_STORAGE_KEY);
                setError(result.error);
                return;
            }
            const next: LoadedDisagreements = {
                model: result.result.model,
                promptVersion: result.result.promptVersion,
                disagreements: result.disagreements,
            };
            setLoaded(next);
            setVerdicts(new Map());
            setLoading(true);
            try {
                sessionStore()?.setItem(
                    DISAGREEMENTS_STORAGE_KEY,
                    JSON.stringify(next)
                );
            } catch {
                // A full session store only costs the reload: the review
                // itself runs from memory.
            }
            apply(
                await openedVerdicts(
                    openVerdicts,
                    next.disagreements.map((d) => d.verdictId)
                )
            );
        },
        [openVerdicts, apply]
    );

    const review = useMemo<DisagreementReview>(
        () => ({
            loaded,
            verdicts,
            loading,
            error,
            notice,
            setNotice,
            load,
        }),
        [loaded, verdicts, loading, error, notice, load]
    );

    return (
        <DisagreementReviewContext value={review}>
            {children}
        </DisagreementReviewContext>
    );
}
