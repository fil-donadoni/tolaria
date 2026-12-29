// PROTOTYPE — the real board card, invisible, clipped to its parent's box: a
// strip or a medallion gets the real click, Card Menu and preview for free.
import type { ReactNode } from "react";

export default function ProtoHit({ children }: { children: ReactNode }) {
    return (
        <div className="absolute inset-0 z-20 overflow-hidden opacity-0">
            {children}
        </div>
    );
}
