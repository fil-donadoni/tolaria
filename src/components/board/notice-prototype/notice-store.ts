// PROTOTYPE (throwaway) — transient surfaces, branch prototype/board-ground.
// Question: where do news, status, alarms, reveals and the collapsed choice
// live so the player always looks in the same place? Sample content only,
// fired by hand from the proto toolbar; nothing comes from the engine.
import { useSyncExternalStore } from "react";

export type NewsTone = "success" | "info" | "danger";
export interface News {
    id: number;
    tone: NewsTone;
    text: string;
    /** ms; 0 = stays until dismissed */
    ttl: number;
}

export interface NoticeState {
    news: News[];
    thinking: boolean;
    pending: boolean;
    /** id of the running reveal, 0 = none */
    reveal: number;
    /** the running board guidance sample, null = none */
    guide: GuideSample | null;
    /** how many board picks the player made for it */
    picked: number;
}

export const GUIDES = {
    target: { text: "Choose a target for Unsummon", need: 1, cancel: true },
    convoke: {
        text: "Tap creatures to pay for the spell",
        need: 3,
        cancel: true,
    },
    sacrifice: { text: "Sacrifice a creature", need: 1, cancel: false },
} as const;
export type GuideSample = keyof typeof GUIDES;

export const SAMPLES = {
    scry: {
        tone: "success",
        text: "You scried 2 with Preordain: Lightning Bolt on top, Swamp on the bottom",
        ttl: 5000,
    },
    "opp scry": {
        tone: "info",
        text: "Opponent surveilled 2: Hill Giant into the graveyard, 1 on top",
        ttl: 5000,
    },
    pile: {
        tone: "info",
        text: "Opponent took Pile 2: Hill Giant, Lightning Bolt",
        ttl: 5000,
    },
    "bot skip": {
        tone: "info",
        text: "Bot hit an error and skipped a decision",
        ttl: 6000,
    },
    error: {
        tone: "danger",
        text: "That spell can't be cast: not enough mana",
        ttl: 0,
    },
} as const satisfies Record<string, Omit<News, "id">>;
export type SampleKey = keyof typeof SAMPLES;

export const REVEAL_MS = 5000;

let state: NoticeState = {
    news: [],
    thinking: false,
    pending: false,
    reveal: 0,
    guide: null,
    picked: 0,
};
let seq = 1;
const subs = new Set<() => void>();
function set(next: Partial<NoticeState>) {
    state = { ...state, ...next };
    for (const s of subs) s();
}

export function dismiss(id: number) {
    set({ news: state.news.filter((n) => n.id !== id) });
}
export function fire(key: SampleKey) {
    const n: News = { id: seq++, ...SAMPLES[key] };
    set({ news: [...state.news, n] });
    if (n.ttl) window.setTimeout(() => dismiss(n.id), n.ttl);
}
/** a free-text news line (the card-menu prototype reports the pick here) */
export function say(text: string) {
    const n: News = { id: seq++, tone: "info", text, ttl: 2500 };
    set({ news: [...state.news, n] });
    window.setTimeout(() => dismiss(n.id), n.ttl);
}
export function toggle(key: "thinking" | "pending") {
    set({ [key]: !state[key] });
}
export function startGuide(key: GuideSample | null) {
    set({ guide: state.guide === key ? null : key, picked: 0 });
}
export function pick() {
    if (!state.guide) return;
    set({ picked: Math.min(GUIDES[state.guide].need, state.picked + 1) });
}
export function reveal() {
    const id = seq++;
    set({ reveal: id });
    window.setTimeout(() => {
        if (state.reveal === id) set({ reveal: 0 });
    }, REVEAL_MS);
}
export function closeReveal() {
    set({ reveal: 0 });
}

export function useNoticeState(): NoticeState {
    return useSyncExternalStore(
        (cb) => {
            subs.add(cb);
            return () => subs.delete(cb);
        },
        () => state
    );
}
