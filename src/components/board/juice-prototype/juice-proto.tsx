// PROTOTYPE (throwaway) — "light, depth and motion" on the board as it is,
// `?juice=0|A|B`, branch prototype/board-ground. Style-PRD question: does the
// current identity (graphite, ivory, Geist — untouched here) read as a GAME
// once it gets ambient light, depth and one motion per state?
//   0  today
//   A  discreet    B  marked (same devices, ~1.8x)
// Devices: vignette + lamp on the ground; a glow on the side of whoever has
// the turn; cards lifted off the table by a shadow; top-lit bevel on the pod
// and seat plates; the pod breathes on your priority; the primary button
// answers hover/press and gets one light sweep when it becomes yours.
import { useEffect, useState } from "react";
import { useJuiceVariant } from "./juice-variant";

const CSS = `
html[data-juice]{--j:1}
html[data-juice="B"]{--j:1.8}
html[data-juice] [data-arrow-anchor-permanent]{
  border-radius:var(--card-radius,8%);
  box-shadow:0 calc(5px*var(--j)) calc(12px*var(--j)) rgba(0,0,0,.6),0 0 0 1px rgba(0,0,0,.35);
}
html[data-juice] [data-pod-proto],
html[data-juice] [data-arrow-anchor-player]{
  background-image:linear-gradient(180deg,rgba(255,255,255,calc(.05*var(--j))),rgba(255,255,255,0) 38%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,calc(.12*var(--j))),inset 0 -1px 0 rgba(0,0,0,.6),0 calc(14px*var(--j)) calc(34px*var(--j)) -10px rgba(0,0,0,.8);
}
html[data-juice] [data-pod-proto][data-mode="go"]{animation:juice-breathe 2.8s ease-in-out infinite}
@keyframes juice-breathe{
  0%,100%{box-shadow:inset 0 1px 0 rgba(255,255,255,calc(.12*var(--j))),0 calc(14px*var(--j)) calc(34px*var(--j)) -10px rgba(0,0,0,.8),0 0 0 0 rgba(52,211,153,0)}
  50%{box-shadow:inset 0 1px 0 rgba(255,255,255,calc(.12*var(--j))),0 calc(14px*var(--j)) calc(34px*var(--j)) -10px rgba(0,0,0,.8),0 0 calc(22px*var(--j)) 0 rgba(52,211,153,calc(.28*var(--j)))}
}
html[data-juice] [data-pod-primary]{
  position:relative;overflow:hidden;
  transition:transform 90ms ease-out,filter 90ms ease-out,box-shadow 90ms ease-out;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.7),inset 0 -3px 0 rgba(0,0,0,.22),0 calc(4px*var(--j)) calc(10px*var(--j)) rgba(0,0,0,.5);
}
html[data-juice] [data-pod-primary]:not(:disabled):hover{transform:translateY(-1px);filter:brightness(1.06)}
html[data-juice] [data-pod-primary]:not(:disabled):active{transform:translateY(2px) scale(.985);box-shadow:inset 0 2px 4px rgba(0,0,0,.35)}
html[data-juice] [data-pod-primary]::after{
  content:"";position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(105deg,transparent 35%,rgba(255,255,255,.75) 50%,transparent 65%);
  transform:translateX(-120%);animation:juice-sweep 700ms ease-out 120ms 1 both;
}
@keyframes juice-sweep{to{transform:translateX(120%)}}
@keyframes juice-glow{0%,100%{opacity:.75}50%{opacity:1}}
@media (prefers-reduced-motion: reduce){
  html[data-juice] [data-pod-proto],html[data-juice] [data-pod-primary]::after,.juice-glow{animation:none!important}
}
`;

/** Whose turn it is, read off the real pod's strip (prototype shortcut). */
function useMyTurn(): boolean {
    const [mine, setMine] = useState(true);
    useEffect(() => {
        const read = () => {
            const t = document.querySelector(
                "[data-controller-turn-strip]"
            )?.textContent;
            if (t) setMine(/your turn/i.test(t));
        };
        read();
        const id = window.setInterval(read, 400);
        return () => window.clearInterval(id);
    }, []);
    return mine;
}

export default function JuiceProto() {
    const v = useJuiceVariant();
    const mine = useMyTurn();
    useEffect(() => {
        if (v === "0") delete document.documentElement.dataset.juice;
        else document.documentElement.dataset.juice = v;
        return () => {
            delete document.documentElement.dataset.juice;
        };
    }, [v]);
    if (!import.meta.env.DEV || v === "0") return null;
    const k = v === "B" ? 1.8 : 1;
    const layer = "pointer-events-none fixed inset-0";
    return (
        <>
            <style>{CSS}</style>
            {/* lamp over the table + vignette */}
            <div
                className={layer}
                style={{
                    background: `radial-gradient(70% 45% at 50% 0%, rgba(239,233,218,${0.07 * k}), transparent 70%), radial-gradient(ellipse at 50% 48%, transparent 48%, rgba(0,0,0,${Math.min(0.75, 0.42 * k)}) 100%)`,
                }}
            />
            {/* the side of whoever has the turn glows in their signal colour */}
            <div
                className={`${layer} juice-glow`}
                style={{
                    transition: "opacity 900ms ease",
                    opacity: mine ? 1 : 0,
                    animation: "juice-glow 6s ease-in-out infinite",
                    background: `radial-gradient(75% 38% at 50% 100%, rgba(52,211,153,${0.13 * k}), transparent 70%)`,
                }}
            />
            <div
                className={layer}
                style={{
                    transition: "opacity 900ms ease",
                    opacity: mine ? 0 : 1,
                    background: `radial-gradient(75% 38% at 50% 0%, rgba(251,113,133,${0.13 * k}), transparent 70%)`,
                }}
            />
        </>
    );
}
