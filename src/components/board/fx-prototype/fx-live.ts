// PROTOTYPE (throwaway) — the grammar on the REAL game.
//
// The wire is a pure snapshot (no event feed), so — exactly like
// `useRecentArrivals` — this diffs two consecutive snapshots by card instance
// id and plays the grammar on what changed:
//   - a permanent left the battlefield  -> its mark IN PLACE, then the journey
//     to its real destination (the pile tile / the hand slot the app really
//     mounted, revealed on landing: the whole transition is one motion);
//   - damage marked, counters, P/T      -> mark in place;
//   - a token appeared                  -> forms in place;
//   - a card was drawn                  -> journey library -> hand;
//   - combat damage                     -> each attacker LUNGES at its blocker
//     (or at the defending side), in sequence, with the damage numbers at the
//     impact; the dead leave afterwards.
// Hand -> Stack -> battlefield/graveyard is NOT touched: the app already flies
// the card there (shared `layoutId`).
//
// What a snapshot cannot say (and so this file GUESSES): WHY a card left —
// destroyed, sacrificed or dead from damage all look the same.
import { getDefinition } from "@convex/cards";
import type { CardInstance, Combat, Player, StackItem } from "~/types/game";
import {
    box,
    centre,
    cloneEl,
    type FxCtx,
    hideUntilLanding,
    pulse,
    reducedMotion,
    reveal,
    rotationOf,
    veil,
    zoneEl,
    zoneRect,
} from "./fx-dom";
import { counter, journey, token } from "./fx-events";
import { PERMANENT } from "./fx-selectors";
import { fxSettings } from "./fx-settings";
import { damage, type LeaveKind, MARKS } from "./fx-variant-d";

type Zone = "battlefield" | "hand" | "graveyard" | "exile" | "stack";
interface Where {
    zone: Zone;
    owner: string;
    card: CardInstance;
}
export interface Snap {
    viewer: string;
    where: Map<string, Where>;
    hand: Map<string, number>;
    lib: Map<string, number>;
    life: Map<string, number>;
    stack: number;
    combat?: Combat;
}

export function takeSnap(
    viewer: string,
    players: Player[],
    stack: StackItem[],
    combat: Combat | undefined
): Snap {
    const where = new Map<string, Where>();
    const hand = new Map<string, number>();
    const lib = new Map<string, number>();
    const life = new Map<string, number>();
    for (const p of players) {
        const put = (zone: Zone, cards: (CardInstance | null)[]) => {
            for (const c of cards)
                if (c) where.set(c.id, { zone, owner: p.id, card: c });
        };
        put("hand", p.hand);
        put("battlefield", p.battlefield);
        put("graveyard", p.graveyard);
        put("exile", p.exile);
        hand.set(p.id, p.hand.length);
        lib.set(
            p.id,
            Array.isArray(p.library) ? p.library.length : p.library.count
        );
        life.set(p.id, p.life);
    }
    for (const s of stack)
        where.set(s.id, { zone: "stack", owner: s.castById ?? "", card: s });
    return { viewer, where, hand, lib, life, stack: stack.length, combat };
}

// ---- what the DOM looked like BEFORE the snapshot landed -------------------

// Both caches outlive a commit on purpose: the board drops a dead card's node
// one commit BEFORE the game context shows it in its new zone (measured), so
// "what was removed" has to be remembered across commits, not read in one.
const KEEP_MS = 2000;
const rects = new Map<string, { rect: DOMRect; rot: number; t: number }>();
const removed = new Map<string, { el: HTMLElement; t: number }>();
let busyUntil = 0;
let observer: MutationObserver | null = null;

function refreshRects() {
    const now = performance.now();
    if (now < busyUntil) return;
    for (const el of document.querySelectorAll<HTMLElement>(PERMANENT)) {
        const rect = el.getBoundingClientRect();
        const id = el.getAttribute("data-arrow-anchor-permanent");
        if (id && rect.width > 0)
            rects.set(id, { rect, rot: rotationOf(el), t: now });
    }
    for (const [id, r] of rects) if (now - r.t > KEEP_MS) rects.delete(id);
    for (const [id, r] of removed) if (now - r.t > KEEP_MS) removed.delete(id);
}

function ingest(records: MutationRecord[]) {
    const t = performance.now();
    for (const r of records)
        for (const n of r.removedNodes) {
            if (!(n instanceof HTMLElement)) continue;
            const els = n.matches(PERMANENT)
                ? [n]
                : [...n.querySelectorAll<HTMLElement>(PERMANENT)];
            for (const el of els) {
                const id = el.getAttribute("data-arrow-anchor-permanent");
                if (id) removed.set(id, { el, t });
            }
        }
}

export function startWatching() {
    if (observer) return () => {};
    observer = new MutationObserver(ingest);
    observer.observe(document.body, { childList: true, subtree: true });
    const t = window.setInterval(refreshRects, 400);
    return () => {
        observer?.disconnect();
        observer = null;
        window.clearInterval(t);
    };
}

// ---- the diff ---------------------------------------------------------------

interface Leave {
    id: string;
    kind: LeaveKind;
    /** the destination zone belongs to the bottom seat */
    mine: boolean;
    /** the card is nowhere visible any more (token, library, hidden hand) */
    gone: boolean;
}

function num(v: unknown): number {
    return typeof v === "number" ? v : Number(v) || 0;
}
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
const q = (id: string) => CSS.escape(id);

export function onSnapshot(prev: Snap | null, cur: Snap) {
    if (observer) ingest(observer.takeRecords());
    try {
        if (
            prev &&
            prev.viewer === cur.viewer &&
            fxSettings.live &&
            !reducedMotion()
        )
            play(prev, cur);
    } finally {
        window.requestAnimationFrame(refreshRects);
    }
}

function play(prev: Snap, cur: Snap) {
    const ms = (n: number) => n / fxSettings.speed;
    const leaves: Leave[] = [];
    const hits: { id: string; amount: number }[] = [];
    const bumps: { id: string; text: string; good: boolean }[] = [];
    const tokens: string[] = [];

    for (const [id, was] of prev.where) {
        if (was.zone !== "battlefield") continue;
        const now = cur.where.get(id);
        if (!now) {
            const handGrew =
                (cur.hand.get(was.owner) ?? 0) >
                (prev.hand.get(was.owner) ?? 0);
            leaves.push({
                id,
                kind: was.card.isToken
                    ? "destroy"
                    : handGrew
                      ? "bounce"
                      : "library",
                mine: was.owner === cur.viewer,
                gone: true,
            });
            continue;
        }
        const mine = now.owner === cur.viewer;
        if (now.zone === "graveyard")
            leaves.push({ id, kind: "destroy", mine, gone: false });
        else if (now.zone === "exile")
            leaves.push({ id, kind: "exile", mine, gone: false });
        else if (now.zone === "hand")
            leaves.push({ id, kind: "bounce", mine, gone: false });
        else if (now.zone === "battlefield") {
            const dmg = num(now.card.damageMarked) - num(was.card.damageMarked);
            if (dmg > 0) hits.push({ id, amount: dmg });
            const k = "+1/+1";
            const dc =
                num(now.card.counters?.[k]) - num(was.card.counters?.[k]);
            const dp = num(now.card.power) - num(was.card.power);
            const dt = num(now.card.toughness) - num(was.card.toughness);
            if (dc !== 0)
                bumps.push({
                    id,
                    text: `${signed(dc)}/${signed(dc)}`,
                    good: dc > 0,
                });
            else if (dp !== 0 || dt !== 0)
                bumps.push({
                    id,
                    text: `${signed(dp)}/${signed(dt)}`,
                    good: dp + dt > 0,
                });
        }
    }
    for (const [id, now] of cur.where)
        if (
            now.zone === "battlefield" &&
            now.card.isToken &&
            !prev.where.has(id)
        )
            tokens.push(id);

    // a whole different game (scenario swap), not a board event
    if (leaves.length > 60) return;

    // ---- combat damage: who hit whom --------------------------------------
    const c = prev.combat;
    const pairs = new Map<string, string[]>(); // attacker -> its blockers
    if (c) {
        for (const a of c.attackerIds) pairs.set(a, []);
        for (const [k, vs] of Object.entries(c.blockerAssignments ?? {})) {
            if (pairs.has(k)) pairs.get(k)?.push(...vs);
            else for (const a of vs) pairs.get(a)?.push(k);
        }
    }
    const fighters = new Set([...pairs.keys(), ...[...pairs.values()].flat()]);
    const lifeDropped = [...cur.life].some(
        ([p, l]) => l < (prev.life.get(p) ?? l)
    );
    const isCombat =
        pairs.size > 0 &&
        prev.stack === 0 &&
        (lifeDropped ||
            leaves.some((l) => fighters.has(l.id)) ||
            hits.some((h) => fighters.has(h.id)));

    // ---- the timeline ------------------------------------------------------
    const seqGap = (n: number) =>
        Math.min(ms(fxSettings.gap), ms(fxSettings.cap) / Math.max(1, n));

    // Every leaving card is taken over NOW (before the first paint without
    // it) and waits in place until its turn.
    const wraps = new Map<string, HTMLElement>();
    const prepared = leaves
        .map((l) => ({ l, t: prepareLeave(l) }))
        .filter((x) => x.t !== null);
    for (const p of prepared) if (p.t) wraps.set(p.l.id, p.t.wrap);

    let combatEnd = 0;
    if (isCombat) {
        const order = [...pairs.keys()]
            .filter((a) => rects.has(a))
            .sort(
                (a, b) =>
                    (rects.get(a)?.rect.left ?? 0) -
                    (rects.get(b)?.rect.left ?? 0)
            );
        const step = seqGap(order.length) + ms(90);
        order.forEach((att, i) => {
            const at = i * step;
            const blockers = (pairs.get(att) ?? []).filter((b) => rects.has(b));
            lunge(att, blockers[0], wraps, at, ms);
            window.setTimeout(
                () => {
                    const assigned = c?.damageAssignments?.[att];
                    let back = 0;
                    for (const b of blockers) {
                        const dealt =
                            assigned?.[b] ??
                            (blockers.length === 1
                                ? num(prev.where.get(att)?.card.power)
                                : 0);
                        hit(b, dealt, ms);
                        back += num(prev.where.get(b)?.card.power);
                    }
                    hit(att, back, ms);
                },
                at + ms(110)
            );
        });
        combatEnd = order.length * step + ms(200);
    }

    // Lethal damage from a spell (Lightning Bolt): the snapshot only shows
    // the death. GUESS the number from the resolved spell's text, show the
    // hit first, then the death (the engine will declare it — owner: yes).
    const spellHit = new Map<string, number>();
    for (const [sid, was] of prev.where) {
        if (was.zone !== "stack" || cur.where.get(sid)?.zone === "stack")
            continue;
        const n = damageInText(was.card);
        if (!n) continue;
        for (const t of (was.card as StackItem).targets ?? [])
            if (leaves.some((l) => l.id === t.id)) spellHit.set(t.id, n);
    }

    const fromCombat = prepared.filter((p) => isCombat && fighters.has(p.l.id));
    const others = prepared.filter((p) => !fromCombat.includes(p));
    let end = combatEnd;
    for (const [group, start] of [
        [others, 0],
        [fromCombat, combatEnd],
    ] as const) {
        const g = seqGap(group.length);
        group.forEach((p, i) => {
            if (!p.t) return;
            const n = spellHit.get(p.l.id);
            if (n) hit(p.l.id, n, ms);
            const at = start + g * i + (n ? ms(320) : 0);
            end = Math.max(end, runLeave(p.l, p.t, at, ms));
        });
    }

    for (const h of hits)
        if (!(isCombat && fighters.has(h.id))) hit(h.id, h.amount, ms);
    for (const b of bumps) {
        const ctx = liveCtx(b.id, ms);
        if (ctx) counter(ctx, b.text, b.good);
    }
    for (const id of tokens) {
        const ctx = liveCtx(id, ms);
        if (ctx) token(ctx);
    }
    drawn(prev, cur, ms);

    if (end > 0) holdReflow(end);
    const n = leaves.length + hits.length + bumps.length + tokens.length;
    if (n > 0 || isCombat)
        fxSettings.last = `${isCombat ? "combat · " : ""}${leaves.length} left · ${hits.length} hit · ${bumps.length} P/T · ${tokens.length} token`;
}

// ---- pieces -----------------------------------------------------------------

function damageInText(card: CardInstance): number {
    try {
        const text = getDefinition(card.card.id).oracleText ?? "";
        return Number(/deals (\d+) damage/.exec(text)?.[1] ?? 0);
    } catch {
        return 0;
    }
}

function liveCtx(id: string, ms: (n: number) => number): FxCtx | null {
    const card = document.querySelector<HTMLElement>(
        `[data-arrow-anchor-permanent="${q(id)}"]`
    );
    if (!card) return null;
    const rect = card.getBoundingClientRect();
    return { card, rect, source: rect, mine: true, ms, rot: rotationOf(card) };
}

/** A damage number on a card that is still there, or on where it WAS. */
function hit(id: string, amount: number, ms: (n: number) => number) {
    if (amount <= 0) return;
    const live = liveCtx(id, ms);
    const was = rects.get(id);
    const rect = live?.rect ?? was?.rect;
    if (!rect) return;
    damage({
        card: live?.card ?? document.body,
        rect,
        source: rect,
        mine: true,
        ms,
        rot: live?.rot ?? was?.rot ?? 0,
        amount: `−${amount}`,
    });
}

/** The attacker jabs toward what it hits and comes back. */
function lunge(
    att: string,
    blocker: string | undefined,
    wraps: Map<string, HTMLElement>,
    delay: number,
    ms: (n: number) => number
) {
    const a = rects.get(att);
    if (!a) return;
    const from = centre(a.rect);
    let dx = 0;
    let dy = from.y > window.innerHeight / 2 ? -1 : 1;
    const b = blocker ? rects.get(blocker) : undefined;
    if (b) {
        const to = centre(b.rect);
        const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        dx = (to.x - from.x) / len;
        dy = (to.y - from.y) / len;
    }
    const reach = b ? 34 : 26;
    const peak = `${dx * reach}px ${dy * reach}px`;
    const frames = [
        { translate: "0px 0px", easing: "cubic-bezier(0.5, 0, 0.9, 0.4)" },
        {
            translate: peak,
            offset: 0.42,
            easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
        },
        { translate: "0px 0px" },
    ];
    const opts = { duration: ms(260), delay, composite: "add" as const };
    wraps.get(att)?.animate(frames, opts);
    document
        .querySelector<HTMLElement>(`[data-card-slot="${q(att)}"]`)
        ?.animate(frames, opts);
}

interface Prepared {
    wrap: HTMLElement;
    from: { rect: DOMRect; rot: number };
    to: DOMRect;
    endRot: number;
    /** the element the app mounted at the destination, hidden until landing */
    dest: HTMLElement | null;
}

function prepareLeave(l: Leave): Prepared | null {
    const from = rects.get(l.id);
    const node = removed.get(l.id)?.el;
    if (!from || !node) return null;
    removed.delete(l.id);
    const zone = MARKS[l.kind].zone;
    let dest: HTMLElement | null = null;
    let to: DOMRect | null = null;
    let endRot = 0;
    if (!l.gone && zone === "hand") {
        dest = document.querySelector<HTMLElement>(
            `[data-card-slot="${q(l.id)}"]`
        );
        if (dest) {
            const t = dest.style.transform;
            endRot = Number(/rotate\(([-\d.]+)deg\)/.exec(t)?.[1] ?? 0);
            const sc = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
            const c = centre(dest.getBoundingClientRect());
            const w = dest.offsetWidth * sc;
            const h = dest.offsetHeight * sc;
            to = new DOMRect(c.x - w / 2, c.y - h / 2, w, h);
        }
    } else if (!l.gone)
        dest = document.querySelector<HTMLElement>(
            `[data-flight-id="${q(l.id)}"]`
        );
    to ??= zoneRect(zone, l.mine);
    hideUntilLanding(dest);

    // The REAL node the app just unmounted, put back exactly where it was.
    const wrap = box(from.rect);
    for (const n of [node, ...node.querySelectorAll<HTMLElement>("*")]) {
        n.removeAttribute("data-arrow-anchor-permanent");
        n.removeAttribute("data-flight-id");
    }
    node.style.cssText +=
        ";position:absolute;inset:0;width:100%;height:100%;transform:none;translate:none;margin:0";
    wrap.appendChild(node);
    return { wrap, from, to, endRot, dest };
}

/** Mark in place, then the journey. Returns when it lands (ms from now). */
function runLeave(
    l: Leave,
    p: Prepared,
    delay: number,
    ms: (n: number) => number
): number {
    const m = MARKS[l.kind];
    const dur = ms(520);
    const a = centre(p.from.rect);
    const b = centre(p.to);
    const scale = p.to.width / p.from.rect.width;
    const end = `translate(${b.x - a.x}px, ${b.y - a.y}px) rotate(${p.endRot}deg) scale(${scale})`;
    if ("hostile" in m && m.hostile)
        window.setTimeout(() => veil(p.from.rect, ms(300), p.from.rot), delay);
    // a tapped card straightens up on the way
    const tap = p.wrap.querySelector<HTMLElement>("[data-tap-visual]");
    if (tap && p.from.rot !== 0)
        tap.animate(
            [
                { transform: `rotate(${p.from.rot}deg)` },
                { transform: "rotate(0deg)" },
            ],
            {
                duration: dur * 0.6,
                delay: delay + dur * 0.26,
                fill: "both",
                easing: "ease-in-out",
            }
        );
    const land = () => {
        reveal(p.dest);
        p.wrap.remove();
    };
    void p.wrap
        .animate(
            [
                { transform: "none", filter: "none", opacity: 1 },
                { transform: m.pose, filter: m.mark, opacity: 1, offset: 0.26 },
                { transform: end, filter: m.mark, opacity: 1, offset: 0.9 },
                // the mark clears as it lands: the real card takes over
                {
                    transform: end,
                    filter: p.dest ? "none" : m.mark,
                    opacity: p.dest ? 1 : 0,
                },
            ],
            {
                duration: dur,
                delay,
                fill: "both",
                easing: "cubic-bezier(0.45, 0, 0.3, 1)",
            }
        )
        .finished.then(land, land);
    window.setTimeout(
        () => pulse(p.to, m.color, ms(360), p.endRot),
        delay + dur * 0.9
    );
    return delay + dur;
}

/** Draw: the top of the library travels to the hand. */
function drawn(prev: Snap, cur: Snap, ms: (n: number) => number) {
    for (const [pid, count] of cur.hand) {
        const mine = pid === cur.viewer;
        const fell = (prev.lib.get(pid) ?? 0) - (cur.lib.get(pid) ?? 0);
        const grew = count - (prev.hand.get(pid) ?? 0);
        const n = Math.min(fell, grew, 7);
        if (n <= 0) continue;
        const lib = zoneEl("library", mine);
        if (!lib) continue;
        const from = lib.getBoundingClientRect();
        const fresh = mine
            ? [...cur.where]
                  .filter(
                      ([id, w]) =>
                          w.zone === "hand" &&
                          w.owner === pid &&
                          !prev.where.has(id)
                  )
                  .map(([id]) => id)
            : [];
        for (let i = 0; i < n; i++) {
            const slot = fresh[i]
                ? document.querySelector<HTMLElement>(
                      `[data-card-slot="${q(fresh[i])}"]`
                  )
                : null;
            let to = zoneRect("hand", mine);
            let rot = 0;
            if (slot) {
                const t = slot.style.transform;
                rot = Number(/rotate\(([-\d.]+)deg\)/.exec(t)?.[1] ?? 0);
                const c = centre(slot.getBoundingClientRect());
                to = new DOMRect(
                    c.x - slot.offsetWidth / 2,
                    c.y - slot.offsetHeight / 2,
                    slot.offsetWidth,
                    slot.offsetHeight
                );
                hideUntilLanding(slot);
            } else {
                const c = centre(to);
                to = new DOMRect(c.x - 30, c.y - 42, 60, 84);
            }
            const back = cloneEl(lib, from);
            const show = () => {
                reveal(slot);
            };
            void journey(back, from, to, {
                dur: ms(420),
                delay: ms(90) * i,
                rot,
                fade: !slot,
            }).then(show, show);
        }
    }
}

/** Survivors do not close ranks while the leaving cards are still standing:
 *  the slots' own reflow transitions (already started by this commit) are
 *  paused, and resumed when the last card has left. */
function holdReflow(total: number) {
    busyUntil = performance.now() + total + 450;
    const held: Animation[] = [];
    for (const s of document.querySelectorAll<HTMLElement>("[data-card-slot]"))
        for (const a of s.getAnimations())
            if (a instanceof CSSTransition && a.playState === "running") {
                a.pause();
                held.push(a);
            }
    window.setTimeout(() => {
        for (const a of held) if (a.playState === "paused") a.play();
    }, total);
}
