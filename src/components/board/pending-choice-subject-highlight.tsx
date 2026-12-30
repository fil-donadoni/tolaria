import { useContext } from "react";
import { GameContext } from "~/hooks/useGameContext";
import { usePendingChoiceHighlight } from "~/hooks/usePendingChoiceHighlight";

/** Lights the permanent the head pending choice is about, for both seats.
 *  Mounted INSIDE the board surface's arrow-highlight provider: the prompt
 *  itself renders outside it, so it cannot write the highlight. Renders
 *  nothing. */
export default function PendingChoiceSubjectHighlight() {
    const game = useContext(GameContext);
    usePendingChoiceHighlight(game?.pendingChoices?.[0]?.subjectInstanceId);
    return null;
}
