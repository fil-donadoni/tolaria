import type { ViewportRect } from "~/lib/visible-rect";

/** Selectors of the DOM elements a lit highlight node may render as (issue
 *  #9326): a stack row, a permanent, a player nameplate, a zone pile. Node ids
 *  are opaque — an activated ability's stack item even shares its source
 *  permanent's id — so every node is looked up under every anchor kind; a
 *  miss costs nothing. A zone pile's node id is `<zone>-pile:<ownerId>`
 *  (`zonePileNodeId`). */
export function focusNodeSelectors(nodeId: string): string[] {
    const pile = /^(graveyard|exile)-pile:(.+)$/.exec(nodeId);
    if (pile) {
        return [`[data-arrow-anchor-${pile[1]}="${cssString(pile[2])}"]`];
    }
    const id = cssString(nodeId);
    return [
        `[data-arrow-anchor-stack="${id}"]`,
        `[data-arrow-anchor-permanent="${id}"]`,
        `[data-arrow-anchor-player="${id}"]`,
        // Anything else drawn as PART of the node, outside its box.
        `[data-focus-node="${id}"]`,
    ];
}

/** Escape a value for a double-quoted CSS attribute selector. */
function cssString(v: string): string {
    return v.replace(/["\\]/g, "\\$&");
}

/** Padding around each focus hole (px). */
const HOLE_PAD = 4;
/** Corner radius of each focus hole (px). */
const HOLE_RADIUS = 8;

/** A padded hole, or the overlap of several: `round` says which corners are a
 *  real corner of one hole (rounded) and which are where two edges cross. */
type Patch = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    round: { tl: boolean; tr: boolean; br: boolean; bl: boolean };
};

/** The overlap of two patches, or `null`. */
function overlapOf(a: Patch, b: Patch): Patch | null {
    const x1 = Math.max(a.x1, b.x1);
    const y1 = Math.max(a.y1, b.y1);
    const x2 = Math.min(a.x2, b.x2);
    const y2 = Math.min(a.y2, b.y2);
    if (x2 <= x1 || y2 <= y1) return null;
    const corner = (
        key: keyof Patch["round"],
        x: "x1" | "x2",
        y: "y1" | "y2",
        cx: number,
        cy: number
    ) => [a, b].some((r) => r.round[key] && r[x] === cx && r[y] === cy);
    return {
        x1,
        y1,
        x2,
        y2,
        round: {
            tl: corner("tl", "x1", "y1", x1, y1),
            tr: corner("tr", "x2", "y1", x2, y1),
            br: corner("br", "x2", "y2", x2, y2),
            bl: corner("bl", "x1", "y2", x1, y2),
        },
    };
}

/** One patch, traced counter-clockwise (cut out of the clockwise outer
 *  rectangle under the nonzero rule) or clockwise (given back). */
function patchPath(p: Patch, clockwise: boolean): string {
    const { x1, y1, x2, y2, round } = p;
    const max = Math.min(HOLE_RADIUS, (x2 - x1) / 2, (y2 - y1) / 2);
    const tl = round.tl ? max : 0;
    const tr = round.tr ? max : 0;
    const br = round.br ? max : 0;
    const bl = round.bl ? max : 0;
    const arc = (r: number, x: number, y: number) =>
        r ? ` A ${r} ${r} 0 0 ${clockwise ? 1 : 0} ${x} ${y}` : "";
    return clockwise
        ? `M ${x1 + tl} ${y1} H ${x2 - tr}${arc(tr, x2, y1 + tr)} V ${y2 - br}${arc(br, x2 - br, y2)} H ${x1 + bl}${arc(bl, x1, y2 - bl)} V ${y1 + tl}${arc(tl, x1 + tl, y1)} Z`
        : `M ${x1 + tl} ${y1}${arc(tl, x1, y1 + tl)} V ${y2 - bl}${arc(bl, x1 + bl, y2)} H ${x2 - br}${arc(br, x2, y2 - br)} V ${y1 + tr}${arc(tr, x2 - tr, y1)} Z`;
}

/** Every hole, and every overlap of holes with the opposite sign: where two
 *  holes meet the winding would drop to -1 and the veil fill that patch back
 *  in, so the overlap is given back once (inclusion–exclusion). The cut is
 *  the holes' exact outline, never their bounding box: that would uncover
 *  slices of unrelated cards beside an L-shaped pair. */
function holePaths(holes: readonly ViewportRect[]): string[] {
    const padded = holes.map<Patch>((r) => ({
        x1: r.left - HOLE_PAD,
        y1: r.top - HOLE_PAD,
        x2: r.left + r.width + HOLE_PAD,
        y2: r.top + r.height + HOLE_PAD,
        round: { tl: true, tr: true, br: true, bl: true },
    }));
    const within = (a: Patch, b: Patch) =>
        a.x1 >= b.x1 && a.y1 >= b.y1 && a.x2 <= b.x2 && a.y2 <= b.y2;
    // A hole inside another (or the same box twice) adds nothing.
    const kept = padded.filter(
        (p, i) =>
            !padded.some(
                (q, j) => i !== j && within(p, q) && (!within(q, p) || j < i)
            )
    );
    const out: string[] = [];
    const visit = (patch: Patch, from: number, count: number) => {
        out.push(patchPath(patch, count % 2 === 0));
        for (let i = from; i < kept.length; i++) {
            const o = overlapOf(patch, kept[i]);
            if (o) visit(o, i + 1, count + 1);
        }
    };
    kept.forEach((p, i) => visit(p, i + 1, 1));
    return out;
}

/** The veil's clip path: the whole viewport (clockwise) minus one hole per lit
 *  element. */
export function veilClipPath(
    holes: readonly ViewportRect[],
    width: number,
    height: number
): string {
    const cut = holePaths(holes).join(" ");
    return `M 0 0 H ${width} V ${height} H 0 Z ${cut}`.trim();
}
