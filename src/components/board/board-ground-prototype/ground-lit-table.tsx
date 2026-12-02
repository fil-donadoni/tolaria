// PROTOTYPE (throwaway) — variant B.
import { GRAIN } from "./ground-proto-params";

interface Props {
    intensity: number;
}

/** Lit table: no illustration at all. The place is made of LIGHT — a lamp
 *  over the table, two seats (yours warm, the opponent's cool), a centre line
 *  between the halves. Seat tints are fixed here; in a real build they would
 *  follow each deck's colours (not wired in the prototype). */
export default function GroundLitTable({ intensity }: Props) {
    const k = intensity;
    return (
        <div
            data-ground-proto="B"
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{ background: "#07080a" }}
        >
            {/* the table top: a lit graphite slab */}
            <div
                className="absolute inset-0"
                style={{
                    background: `radial-gradient(ellipse 75% 70% at 50% 50%, color-mix(in oklab, var(--color-surface-raised, #1b1e24) ${Math.min(100, 70 * k)}%, #07080a) 0%, color-mix(in oklab, var(--color-surface-base) 80%, #07080a) 55%, #07080a 100%)`,
                }}
            />
            {/* opponent seat: cool light from the top */}
            <div
                className="absolute inset-x-0 top-0 h-1/2"
                style={{
                    background: `radial-gradient(ellipse 70% 100% at 50% 0%, color-mix(in oklab, var(--color-mana-u) ${Math.min(60, 13 * k)}%, transparent) 0%, transparent 72%)`,
                }}
            />
            {/* your seat: warm light from the bottom */}
            <div
                className="absolute inset-x-0 bottom-0 h-1/2"
                style={{
                    background: `radial-gradient(ellipse 70% 100% at 50% 100%, color-mix(in oklab, var(--color-mana-r) ${Math.min(60, 13 * k)}%, transparent) 0%, transparent 72%)`,
                }}
            />
            {/* centre line between the two halves */}
            <div
                className="absolute inset-x-0 top-1/2 h-px"
                style={{
                    background:
                        "linear-gradient(90deg, transparent 4%, color-mix(in oklab, var(--color-text-primary) 16%, transparent) 30%, color-mix(in oklab, var(--color-text-primary) 16%, transparent) 70%, transparent 96%)",
                }}
            />
            <div
                className="absolute inset-0 opacity-[0.07]"
                style={{ backgroundImage: GRAIN }}
            />
            <div
                className="absolute inset-0"
                style={{
                    background:
                        "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.6) 100%)",
                }}
            />
        </div>
    );
}
