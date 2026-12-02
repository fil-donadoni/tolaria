// PROTOTYPE (throwaway) — empty deck zones, `?empty=0|A|B|C`, branch
// prototype/board-ground. Question: what does an EMPTY Maindeck / Sideboard /
// search pane show?
//   0  today: hint top-left, empty column headers below it
//   A  hint centred in the free space, NO columns until the first card
//   B  hint centred OVER the empty columns (they stay visible)
//   C  like A, and the zone's filter/group controls wait for the first card too
import { createPortal } from "react-dom";
import { type EmptyVariant, useEmptyVariant } from "./empty-variant";

const VARIANTS: { key: EmptyVariant; label: string }[] = [
    { key: "0", label: "0 · today" },
    { key: "A", label: "A · centred, no columns" },
    { key: "B", label: "B · centred over columns" },
    { key: "C", label: "C · centred, no columns, no controls" },
];

export default function EmptyProtoBar() {
    const v = useEmptyVariant();
    if (!import.meta.env.DEV) return null;
    return createPortal(
        <div className="fixed bottom-20 left-1/2 z-[2000] flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#f5d547] p-1 text-xs font-semibold text-black shadow-lg">
            <span className="px-2 uppercase tracking-widest">empty zone</span>
            {VARIANTS.map((o) => (
                <button
                    key={o.key}
                    type="button"
                    className={`rounded-full px-3 py-1 ${v === o.key ? "bg-black text-[#f5d547]" : ""}`}
                    onClick={() => {
                        const u = new URL(window.location.href);
                        u.searchParams.set("empty", o.key);
                        window.history.replaceState(null, "", u);
                        window.dispatchEvent(new Event("empty-proto"));
                    }}
                >
                    {o.label}
                </button>
            ))}
        </div>,
        document.body
    );
}
