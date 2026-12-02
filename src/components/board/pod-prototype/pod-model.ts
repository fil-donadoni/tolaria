// PROTOTYPE (throwaway) — controller pod redesign, branch prototype/board-ground.
// Question: one box, always the same size, that says what the game waits for
// and carries the one button that moves it on. Four states:
//   waiting    — not your move
//   go         — your priority (Pass, pass-to-end-of-turn, stop)
//   request    — blocking board guidance (targets, convoke, sacrifice)
//   collapsed  — a focused choice dialog was minimised; C brings it back
import { GUIDES, type NoticeState } from "../notice-prototype/notice-store";

export type PodMode = "waiting" | "go" | "request" | "collapsed";

export interface PodView {
    mode: PodMode;
    message: string;
    /** progress of a request, e.g. "1 of 3" */
    count?: string;
    primary?: { label: string; kbd: string; disabled?: boolean };
    cancel: boolean;
}

export function podView(st: NoticeState): PodView {
    if (st.pending)
        return {
            mode: "collapsed",
            message: "Scry 3 — your choice is waiting",
            primary: { label: "Back to the choice", kbd: "C" },
            cancel: false,
        };
    if (st.guide) {
        const g = GUIDES[st.guide];
        return {
            mode: "request",
            message: g.text,
            count: g.need > 1 ? `${st.picked} of ${g.need}` : undefined,
            primary: {
                label: "Done",
                kbd: "Space",
                disabled: st.picked < g.need,
            },
            cancel: g.cancel,
        };
    }
    if (st.thinking)
        return {
            mode: "waiting",
            message: "Opponent is thinking…",
            cancel: false,
        };
    return {
        mode: "go",
        message: "Your priority",
        primary: { label: "Pass", kbd: "Space" },
        cancel: false,
    };
}

export const BLOCKING = (m: PodMode) => m === "request" || m === "collapsed";
// the app accent is the cream of the Pass button: a blocking request needs
// its own colour to read as a different state (prototype literal)
export const ACCENT = "#f2b84b";
export const SELF = "var(--color-signal-self, #3ecf8e)";
