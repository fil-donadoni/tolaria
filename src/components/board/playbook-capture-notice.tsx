// surface-form: dialog
// The Playbook notice (issue #11342, ADR 0187 Decision 5): shown once to a
// designated account, before its first captured game. It says plainly that
// every decision is kept, what is kept and why, and lets the player decline.
// Nothing is captured until it is answered; a decline is for good.

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import GameDialog from "~/components/ui/game-dialog";
import { Button } from "~/components/ui/button";
import { Banner } from "~/components/ui/banner";
import { extractMutationErrorMessage } from "~/lib/mutation-error";

export default function PlaybookCaptureNotice({
    onAnswered,
}: {
    /** Told once the server took the answer. On the board the standing query
     *  unmounts the notice by itself; the design-system specimen closes. */
    onAnswered?: () => void;
} = {}) {
    const answerNotice = useMutation(api.playbookCapture.answerNotice);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const answer = async (choice: "accepted" | "declined") => {
        setPending(true);
        setError(null);
        try {
            await answerNotice({ answer: choice });
            onAnswered?.();
        } catch (err) {
            setError(extractMutationErrorMessage(err));
        } finally {
            setPending(false);
        }
    };

    return (
        <GameDialog
            open
            title="Help teach the Bot"
            dismissable={false}
            showCloseButton={false}
        >
            <div
                className="flex flex-col gap-3 text-sm text-text-muted"
                data-testid="playbook-capture-notice"
            >
                <p>
                    Your account was chosen as a source for the Bot&apos;s
                    Playbook: the play it learns from.
                </p>
                <p>
                    If you agree, from your next game against the Bot on, every
                    decision you make there is kept — the board as you saw it,
                    the moves you could make, and the one you made — with your
                    account and the game it came from. Each one is reviewed
                    before the Bot uses it, and one game in five is set aside to
                    measure how well the Bot learned.
                </p>
                <p>
                    If you decline, nothing is kept, now or later. You will not
                    be asked again.
                </p>
                {/* The answers sit in the body, not a footer: on a phone in
                    landscape the body scrolls, and a scroll region holding
                    nothing focusable cannot be scrolled by keyboard
                    (axe scrollable-region-focusable, check:ui). */}
                <div
                    className="mt-2 flex gap-2"
                    data-testid="playbook-capture-notice-actions"
                >
                    <Button
                        size="large"
                        variant="secondary"
                        className="flex-1"
                        disabled={pending}
                        onClick={() => void answer("declined")}
                    >
                        Decline
                    </Button>
                    <Button
                        size="large"
                        className="flex-1"
                        disabled={pending}
                        onClick={() => void answer("accepted")}
                    >
                        Keep my decisions
                    </Button>
                </div>
                {error && (
                    <Banner tone="danger" role="alert">
                        {error}
                    </Banner>
                )}
            </div>
        </GameDialog>
    );
}
