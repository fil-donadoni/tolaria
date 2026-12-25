import { useEffect } from "react";
import { HOTKEYS, matchesHotkey, REVIEW_MOVE_HOTKEYS } from "~/lib/hotkeys";
import { acceptsShortcut } from "~/lib/keyboard-shortcuts";

/** The Playbook review's keys (issue #13801): 1 to 9 press that move, B is
 *  "Both stand" — the same functions the buttons run. A held key acts once:
 *  each ruling opens the next position, and a repeat would rule that too. */
export function usePlaybookReviewHotkeys({
    moves,
    pick,
    bothStand,
}: {
    moves: number;
    pick: (index: number) => void;
    bothStand: () => void;
}): void {
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.repeat || !acceptsShortcut(event)) return;
            const at = REVIEW_MOVE_HOTKEYS.findIndex((h) =>
                matchesHotkey(event, h)
            );
            if (at >= 0 && at < moves) pick(at);
            else if (matchesHotkey(event, HOTKEYS.reviewBothStand)) bothStand();
            else return;
            event.preventDefault();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [moves, pick, bothStand]);
}
