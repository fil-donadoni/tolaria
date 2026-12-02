// PROTOTYPE (throwaway) — card menu, `?menu=0|A|B`. LEFT-click a permanent
// that has a choice to make (the right click stays the card preview).
//   0  today (nothing intercepted)
//   A  Arena-like: a card whose only ability is a mana choice shows a row of
//      big pips floating over the card, no frame; otherwise abilities are bars
//      beside the card and a mana ability shows its pips inside its own row —
//      one surface, one click
//   B  framed bars beside the card; a mana ability opens a second level
// Both sit above the controller pod (z) and never blur the board.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getDefinition } from "@convex/cards";
import { useGameContext } from "~/hooks/useGameContext";
import ManaSymbol from "../../cards/mana-symbol";
import { useGroundProtoParams } from "../board-ground-prototype/ground-proto-params";
import { say } from "../notice-prototype/notice-store";
import { type MenuAbility, menuFor } from "./card-menu-model";

const Z = "z-[1950]"; // above every board chrome, the controller pod included
const BAR =
    "flex h-10 items-center gap-2 rounded-md border border-[var(--hairline-strong)] bg-surface px-2.5 text-sm font-semibold text-text-primary shadow-[0_6px_20px_rgba(0,0,0,0.6)]";

type Open = { rect: DOMRect; name: string; items: MenuAbility[] };

export default function CardMenuProto() {
    const { menu } = useGroundProtoParams();
    const { allPlayers } = useGameContext();
    const players = useRef(allPlayers);
    useEffect(() => {
        players.current = allPlayers;
    });
    const [open, setOpen] = useState<Open | null>(null);
    const [sub, setSub] = useState<string | null>(null);
    const ref = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

    const only = open?.items.length === 1 ? open.items[0] : null;
    const over = menu === "A" && !!only?.mana; // floats over the card

    useEffect(() => {
        if (menu === "0") return;
        const onMenu = (e: MouseEvent) => {
            if ((e.target as HTMLElement | null)?.closest("[data-card-menu]"))
                return;
            const hit = (e.target as HTMLElement | null)?.closest<HTMLElement>(
                "[data-arrow-anchor-permanent]"
            );
            const id = hit
                ?.closest<HTMLElement>("[data-card-slot]")
                ?.getAttribute("data-card-slot");
            const card = players.current
                .flatMap((p) => p.battlefield)
                .find((c) => c?.id === id);
            const items = card ? menuFor(card) : null;
            if (!hit || !card || !items) return; // today's behaviour
            e.preventDefault();
            e.stopPropagation();
            setSub(null);
            setPos(null);
            setOpen({
                rect: hit.getBoundingClientRect(),
                name: getDefinition(card.card.id).name,
                items,
            });
        };
        const close = (e: Event) => {
            if (e instanceof KeyboardEvent && e.key !== "Escape") return;
            if (
                e instanceof MouseEvent &&
                (e.target as HTMLElement | null)?.closest("[data-card-menu]")
            )
                return;
            setOpen(null);
        };
        document.addEventListener("click", onMenu, true);
        document.addEventListener("pointerdown", close, true);
        window.addEventListener("keydown", close);
        return () => {
            document.removeEventListener("click", onMenu, true);
            document.removeEventListener("pointerdown", close, true);
            window.removeEventListener("keydown", close);
        };
    }, [menu]);

    // place once measured: over the card (A, mana only) or beside it; clamped
    useLayoutEffect(() => {
        if (!open || !ref.current) return;
        const card = open.rect;
        const m = ref.current.getBoundingClientRect();
        let left = over
            ? card.left + card.width / 2 - m.width / 2
            : card.right + 8;
        let top = over ? card.top + card.height / 2 - m.height / 2 : card.top;
        if (!over && left + m.width > window.innerWidth - 8)
            left = card.left - m.width - 8;
        left = Math.max(8, Math.min(left, window.innerWidth - m.width - 8));
        top = Math.max(8, Math.min(top, window.innerHeight - m.height - 8));
        setPos({ left, top });
    }, [open, over, menu, sub]);

    if (!import.meta.env.DEV || menu === "0" || !open) return null;

    const choose = (what: string) => {
        say(`${open.name}: ${what}`);
        setOpen(null);
    };
    const pips = (groups: string[][], size: string) => (
        <span className="flex items-center gap-1.5">
            {groups.map((g) => (
                <button
                    key={g.join("")}
                    type="button"
                    aria-label={`Add ${g.join(" ")}`}
                    onClick={() =>
                        choose(`add ${g.map((s) => `{${s}}`).join("")}`)
                    }
                    className="flex rounded-full shadow-[0_3px_10px_rgba(0,0,0,0.7)] transition-transform duration-100 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                    {g.map((s, i) => (
                        <ManaSymbol
                            key={i}
                            symbol={s}
                            className={`${size} ${i ? "-ml-2" : ""}`}
                        />
                    ))}
                </button>
            ))}
        </span>
    );
    const cost = (a: MenuAbility) => (
        <span className="flex shrink-0 items-center gap-0.5">
            {a.cost.map((c, i) => (
                <ManaSymbol key={i} symbol={c} className="size-5" />
            ))}
        </span>
    );

    const body =
        over && only?.mana ? (
            pips(only.mana, "size-12")
        ) : (
            <div className="flex flex-col items-start gap-1">
                {open.items.map((a) =>
                    a.mana && menu === "A" ? (
                        <div key={a.id} className={BAR} title={a.full}>
                            {cost(a)}
                            <span className="text-text-secondary">Add</span>
                            {pips(a.mana, "size-7")}
                        </div>
                    ) : (
                        <div key={a.id} className="flex items-center gap-1.5">
                            <button
                                type="button"
                                title={a.full}
                                className={`${BAR} hover:bg-white/10`}
                                onClick={() =>
                                    a.mana
                                        ? setSub(sub === a.id ? null : a.id)
                                        : choose(a.label)
                                }
                            >
                                {cost(a)}
                                {a.mana ? "Add mana" : a.label}
                                {a.mana && (
                                    <span className="text-text-secondary">
                                        ›
                                    </span>
                                )}
                            </button>
                            {a.mana && sub === a.id && (
                                <div className={BAR}>
                                    {pips(a.mana, "size-7")}
                                </div>
                            )}
                        </div>
                    )
                )}
            </div>
        );

    return createPortal(
        <div
            ref={ref}
            data-card-menu
            className={`fixed ${Z}`}
            style={{
                left: pos?.left ?? 0,
                top: pos?.top ?? 0,
                visibility: pos ? "visible" : "hidden",
            }}
        >
            {body}
        </div>,
        document.body
    );
}
