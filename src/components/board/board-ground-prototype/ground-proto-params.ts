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
    /** Card gallery prototype: off, or one of the shells. */
    gallery: GalleryKey;
    gcase: GalleryCase;
}

export const GALLERY_VARIANTS = [
    { key: "off", name: "off" },
    { key: "0", name: "today: modal + blur" },
    { key: "A", name: "tray (bottom)" },
    { key: "B", name: "drawer (right)" },
    { key: "C", name: "out of the zone" },
] as const;
export type GalleryKey = (typeof GALLERY_VARIANTS)[number]["key"];
export const GALLERY_CASES = ["pick", "order", "search"] as const;
export type GalleryCase = (typeof GALLERY_CASES)[number];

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
        : "0";
    const ga = p.get("gallery");
    const gallery = GALLERY_VARIANTS.some((v) => v.key === ga)
        ? (ga as GalleryKey)
        : "off";
    const gc = p.get("gcase");
    const gcase = (GALLERY_CASES as readonly string[]).includes(gc ?? "")
        ? (gc as GalleryCase)
        : "pick";
    return { ground, art, intensity, plate, gallery, gcase };
}

export function setGroundParams(next: Partial<GroundProtoParams>) {
    const cur = parseGroundParams(read());
    const merged = { ...cur, ...next };
    const p = new URLSearchParams(read());
    p.set("ground", merged.ground);
    p.set("art", String(merged.art));
    p.set("gi", String(merged.intensity));
    p.set("plate", merged.plate);
    p.set("gallery", merged.gallery);
    p.set("gcase", merged.gcase);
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
