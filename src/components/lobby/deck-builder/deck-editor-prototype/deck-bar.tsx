// PROTOTYPE — phone: the deck's state in one line at the bottom, always there.
import type { ReactNode } from "react";
import type { ProtoEditor } from "./use-proto-editor";

export function MiniCurve({ editor }: { editor: ProtoEditor }) {
    const { buckets } = editor.model;
    const max = Math.max(1, ...buckets.map((b) => b.count));
    return (
        <span
            aria-hidden
            className="flex h-6 items-end gap-0.5 border-b border-border-strong"
        >
            {buckets.map((b) => (
                <span
                    key={b.index}
                    className="w-2 rounded-t-sm bg-parchment"
                    style={{ height: `${(b.count / max) * 100}%` }}
                />
            ))}
        </span>
    );
}

export default function DeckBar({ children }: { children: ReactNode }) {
    return (
        <div className="sticky bottom-0 z-30 flex shrink-0 items-center gap-3 border-t border-border-subtle bg-surface-base px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {children}
        </div>
    );
}
