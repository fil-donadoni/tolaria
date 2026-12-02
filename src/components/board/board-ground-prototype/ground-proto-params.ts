// PROTOTYPE (throwaway) — board ground variants, branch prototype/board-ground.
// Question: can a board ground give a "sense of place" at zero cost to reading
// the board? Four grounds on the real /game route, switchable via `?ground=`.
import { useSyncExternalStore } from "react";

export const GROUND_VARIANTS = [
    { key: "0", name: "Baseline (current graphite)" },
    { key: "A", name: "Playmat (art at the edges, calm centre)" },
    { key: "B", name: "Lit table (no art, light + seats)" },
    { key: "C", name: "Full art, dimmed" },
] as const;

export type GroundKey = (typeof GROUND_VARIANTS)[number]["key"];

export const ART_COUNT = 8;
export const INTENSITIES = [0.5, 1, 1.5, 2] as const;

export interface GroundProtoParams {
    ground: GroundKey;
    /** 1-based index into `public/img/lobby-bg/`. */
    art: number;
    intensity: number;
    /** Desktop seat plate (name + life): 0 centre (today), A left corner
     *  (equal margins), B the same with no panel box. */
    plate: PlateKey;
    /** Transient surfaces: 0 today, A news under the opponent plate + status
     *  chip there too, B news there + status inside the controller pod. */
    notices: NoticeKey;
    /** Controller pod redesign: 0 today, A three bands, B the button is the
     *  box, C status band. */
    pod: PodKey;
    /** Card menu (form 1): 0 today, A Arena-like (pips over the card, mana
     *  inline in the ability row), B framed menu + second level for mana. */
    menu: MenuKey;
    mcase: MenuCase;
}

export const MENU_VARIANTS = [
    { key: "0", name: "today" },
    { key: "A", name: "Arena-like, mana inline" },
    { key: "B", name: "framed, mana second level" },
] as const;
export type MenuKey = (typeof MENU_VARIANTS)[number]["key"];
export const MENU_CASES = [
    "dual land",
    "any colour",
    "equip",
    "abilities",
] as const;
export type MenuCase = (typeof MENU_CASES)[number];

export const POD_VARIANTS = [
    { key: "0", name: "today" },
    { key: "C", name: "status band (verdict)" },
] as const;
export type PodKey = (typeof POD_VARIANTS)[number]["key"];

export const NOTICE_VARIANTS = [
    { key: "0", name: "today" },
    { key: "A", name: "top centre, status too" },
    { key: "B", name: "top centre, status in pod" },
] as const;
export type NoticeKey = (typeof NOTICE_VARIANTS)[number]["key"];

export const PLATE_VARIANTS = [
    { key: "0", name: "centre (today)" },
    { key: "A", name: "left corner, panel" },
    { key: "B", name: "left corner, bare" },
] as const;
export type PlateKey = (typeof PLATE_VARIANTS)[number]["key"];

const EVENT = "ground-proto-change";

function read(): string {
    return window.location.search;
}

function subscribe(onChange: () => void) {
    window.addEventListener(EVENT, onChange);
    window.addEventListener("popstate", onChange);
    return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener("popstate", onChange);
    };
}

export function parseGroundParams(search: string): GroundProtoParams {
    const p = new URLSearchParams(search);
    const g = p.get("ground");
    const ground = GROUND_VARIANTS.some((v) => v.key === g)
        ? (g as GroundKey)
        : "A"; // verdict 2026-12-02: Playmat, intensity x1.5
    const art = Math.min(ART_COUNT, Math.max(1, Number(p.get("art")) || 1));
    const i = Number(p.get("gi"));
    const intensity = (INTENSITIES as readonly number[]).includes(i) ? i : 1.5;
    const pl = p.get("plate");
    const plate = PLATE_VARIANTS.some((v) => v.key === pl)
        ? (pl as PlateKey)
        : "A"; // verdict 2026-12-02: left corner (redesign owed)
    const no = p.get("notices");
    const notices = NOTICE_VARIANTS.some((v) => v.key === no)
        ? (no as NoticeKey)
        : "B"; // verdict 2026-12-02: news top-centre, status on the pod
    const po = p.get("pod");
    const pod = POD_VARIANTS.some((v) => v.key === po) ? (po as PodKey) : "C";
    const me = p.get("menu");
    const menu = MENU_VARIANTS.some((v) => v.key === me)
        ? (me as MenuKey)
        : "A";
    const mc = p.get("mcase");
    const mcase = (MENU_CASES as readonly string[]).includes(mc ?? "")
        ? (mc as MenuCase)
        : "any colour";
    return { ground, art, intensity, plate, notices, pod, menu, mcase };
}

export function setGroundParams(next: Partial<GroundProtoParams>) {
    const cur = parseGroundParams(read());
    const merged = { ...cur, ...next };
    const p = new URLSearchParams(read());
    p.set("ground", merged.ground);
    p.set("art", String(merged.art));
    p.set("gi", String(merged.intensity));
    p.set("plate", merged.plate);
    p.delete("gallery");
    p.delete("gcase");
    p.set("notices", merged.notices);
    p.delete("guide");
    p.set("pod", merged.pod);
    p.set("menu", merged.menu);
    p.set("mcase", merged.mcase);
    window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}?${p.toString()}`
    );
    window.dispatchEvent(new Event(EVENT));
}

export function useGroundProtoParams(): GroundProtoParams {
    const search = useSyncExternalStore(subscribe, read);
    return parseGroundParams(search);
}

export function artSrc(art: number): string {
    return `/img/lobby-bg/${String(art).padStart(2, "0")}.webp`;
}

export const GRAIN =
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";
