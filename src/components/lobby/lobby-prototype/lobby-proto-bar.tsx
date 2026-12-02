// PROTOTYPE (throwaway) — floating switch bar for the lobby prototype, plus
// the page's light-and-motion stylesheet (`?lj=0|A`).
import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
    DECKS_VARIANTS,
    setLobbyProto,
    useLobbyProto,
} from "./lobby-proto-params";

const TILE = `[data-home-play],[data-home-section="last-match"],[data-home-section="tables"] button,[data-home-deck],[data-deck-proto-tile]`;
const each = (suffix: string) =>
    TILE.split(",")
        .map((s) => `html[data-lobby-juice] ${s}${suffix}`)
        .join(",");
const CSS = `
${each("")}{
  transition:transform 160ms ease-out,box-shadow 160ms ease-out,border-color 160ms ease-out;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.14),0 14px 30px -14px rgba(0,0,0,.9);
}
${each(":hover")}{
  transform:translateY(-3px);
  border-color:rgba(239,233,218,.55);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 22px 40px -16px rgba(0,0,0,.95),0 0 26px -6px rgba(239,233,218,.22);
}
${each(":active")}{transform:translateY(1px) scale(.992)}
${each(" [aria-hidden]")}{transition:transform 600ms cubic-bezier(.2,.7,.2,1)}
${each(":hover [aria-hidden]")}{transform:scale(1.06) translateY(-1.5%)}
html[data-lobby-juice] [data-profile-avatar]{
  background:url(/img/lobby-bg/03.webp) center/cover;color:transparent;
  outline:2px solid #34d399;outline-offset:2px;
  box-shadow:0 0 16px rgba(52,211,153,.45);
}
@keyframes lobby-breathe{0%,100%{opacity:.55}50%{opacity:1}}
@media (prefers-reduced-motion: reduce){
  ${each("")},${each(" [aria-hidden]")}{transition:none}
  .lobby-proto-glow{animation:none!important}
}
`;

export default function LobbyProtoBar() {
    const { juice, decks } = useLobbyProto();
    useEffect(() => {
        if (juice) document.documentElement.dataset.lobbyJuice = "A";
        else delete document.documentElement.dataset.lobbyJuice;
        return () => {
            delete document.documentElement.dataset.lobbyJuice;
        };
    }, [juice]);
    if (!import.meta.env.DEV) return null;
    const btn = "rounded-full px-2.5 py-1 text-xs font-semibold";
    const on = "bg-black text-[#ffe45c]";
    const tag = "px-1 text-[10px] font-bold uppercase tracking-widest";
    return createPortal(
        <>
            {juice && <style>{CSS}</style>}
            {juice && (
                <div
                    aria-hidden
                    className="lobby-proto-glow pointer-events-none fixed inset-0 z-0"
                    style={{
                        animation: "lobby-breathe 9s ease-in-out infinite",
                        background:
                            "radial-gradient(60% 40% at 50% 0%, rgba(239,233,218,0.10), transparent 70%), radial-gradient(ellipse at 50% 55%, transparent 50%, rgba(0,0,0,0.5) 100%)",
                    }}
                />
            )}
            <div className="fixed bottom-3 left-1/2 z-[2000] flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]">
                <span className={tag}>page</span>
                <button
                    type="button"
                    className={`${btn} ${juice ? on : ""}`}
                    onClick={() => setLobbyProto({ juice: !juice })}
                >
                    light &amp; motion {juice ? "on" : "off (today)"}
                </button>
                <span className={tag}>decks</span>
                {DECKS_VARIANTS.map((v) => (
                    <button
                        key={v.key}
                        type="button"
                        className={`${btn} ${v.key === decks ? on : ""}`}
                        onClick={() => setLobbyProto({ decks: v.key })}
                    >
                        {v.label}
                    </button>
                ))}
            </div>
        </>,
        document.body
    );
}
