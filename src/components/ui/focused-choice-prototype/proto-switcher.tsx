// PROTOTYPE (issue #15260): the switcher, a narrow strip on the left edge (the
// bottom edge is what is being designed). Keys: ← → variant, 1-6 screen.
import { useEffect, useState } from "react";
import { SCENES, setProto, useProto, VARIANTS } from "./proto-store";

const CELL = "flex size-7 items-center justify-center rounded";

export default function ProtoSwitcher() {
    const proto = useProto();
    // A phone starts folded: the strip would sit on the cards.
    const [open, setOpen] = useState(() => window.innerWidth >= 1000);
    useEffect(() => {
        if (!proto) return;
        function onKey(e: KeyboardEvent) {
            if (!proto || e.target instanceof HTMLInputElement) return;
            const i = VARIANTS.findIndex((v) => v.key === proto.variant);
            const step =
                e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            const scene = e.key === "s" ? SCENES[9] : SCENES[Number(e.key) - 1];
            if (step)
                setProto({
                    ...proto,
                    variant:
                        VARIANTS[(i + step + VARIANTS.length) % VARIANTS.length]
                            .key,
                });
            else if (scene) setProto({ ...proto, scene: scene.key });
        }
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [proto]);
    if (!proto) return null;
    return (
        <div
            data-proto-switcher
            className="fixed top-1/2 left-0 z-[2000] flex -translate-y-1/2 flex-col gap-0.5 rounded-r-md bg-fuchsia-950 p-0.5 font-mono text-xs text-white ring-1 ring-fuchsia-400"
        >
            <button
                title="Fold the prototype strip"
                onClick={() => setOpen((o) => !o)}
                className={CELL}
            >
                {open ? "«" : proto.variant}
            </button>
            {open &&
                VARIANTS.map((v) => (
                    <button
                        key={v.key}
                        title={`Variant ${v.key}: ${v.name}`}
                        onClick={() => setProto({ ...proto, variant: v.key })}
                        className={`${CELL} ${v.key === proto.variant ? "bg-fuchsia-400 text-black" : ""}`}
                    >
                        {v.key}
                    </button>
                ))}
            <hr className="border-fuchsia-400/60" />
            {open &&
                SCENES.map((s, i) => (
                    <button
                        key={s.key}
                        title={s.name}
                        onClick={() =>
                            setProto({
                                ...proto,
                                scene: proto.scene === s.key ? null : s.key,
                            })
                        }
                        className={`${CELL} ${s.key === proto.scene ? "bg-fuchsia-400 text-black" : ""}`}
                    >
                        {i < 9 ? i + 1 : "S"}
                    </button>
                ))}
        </div>
    );
}
