// Mount point for the Verdict Proposal capture of a vs-Bot or a solo game:
// records the human seat's decisions during
// play — both seats in solo — and samples them for the Brain at game end.
// The judge runs for an account that may give a Verdict only (issue #10229):
// no one else is offered the review it feeds. The play-time notes (Plan,
// comment, "obvious") for the seat on screen mount here too, hidden for now
// ({@link PLAY_TIME_NOTES_SHOWN}).
//
// In a vs-Bot game it is also the Playbook's mount (issue #11342): a
// designated account is shown the notice until it answers, and once it has
// accepted, the capture forwards every decision of the game.

import { useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { useVerdictProposalCapture } from "~/hooks/useVerdictProposalCapture";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { canSubmitVerdicts } from "~/lib/adminGating";
import { usePlaybookCaptureStanding } from "~/hooks/usePlaybookCaptureStanding";
import DecisionCaptureNotes from "./decision-capture-notes";
import PlaybookCaptureNotice from "./playbook-capture-notice";

/** The play-time Notes button is hidden on the board (owner ruling
 *  2026-12-17, issue #13159) until the designed capture surface is decided
 *  (issue #10089). Decisions are captured either way; `true` brings the button
 *  back. */
const PLAY_TIME_NOTES_SHOWN: boolean = false;

export default function VerdictProposalCapture({
    gameId,
    seatIds,
    viewerId,
    seq,
    vsAi,
}: {
    gameId: Id<"games">;
    /** The captured seats: a vs-Bot game's human seat (the viewer, pinned to
     *  its own seat), or a solo game's two seats. */
    seatIds: readonly string[];
    /** The seat on screen — the one the notes are about. */
    viewerId: string;
    /** The `seq` of the state on screen. */
    seq: number | undefined;
    /** A vs-Bot game: the only kind whose decisions feed the Playbook. */
    vsAi: boolean;
}) {
    const mayJudge = canSubmitVerdicts(useCurrentUser());
    const standing = usePlaybookCaptureStanding(vsAi);
    // The notice comes BEFORE the first captured game: a game the notice was
    // shown in is never captured, even once accepted — capture starts with
    // the next game. Held for this mount (a reload of that game after the
    // answer does capture its rest).
    const [noticeShownThisGame, setNoticeShownThisGame] = useState(false);
    if (standing === "notice-owed" && !noticeShownThisGame) {
        setNoticeShownThisGame(true);
    }
    useVerdictProposalCapture(
        gameId,
        seatIds,
        mayJudge,
        vsAi && standing === "capturing" && !noticeShownThisGame
    );
    const notes =
        PLAY_TIME_NOTES_SHOWN &&
        mayJudge &&
        seq !== undefined &&
        seatIds.includes(viewerId) ? (
            // Keyed by seat: a solo seat switch never carries the other
            // seat's draft.
            <DecisionCaptureNotes
                key={viewerId}
                gameId={gameId}
                seatId={viewerId}
                seq={seq}
            />
        ) : null;
    return (
        <>
            {vsAi && standing === "notice-owed" && <PlaybookCaptureNotice />}
            {notes}
        </>
    );
}
