// PROTOTYPE (throwaway, issue #11680) — `/admin/design-system?dice=1`: the four dice
// side by side, both seats, no game needed. Opens the real opening-roll scene.
import { useCallback, useState } from "react";
import Die from "./die";
import { DIE_VARIANTS, setDieVariant } from "./die-variant";
import RollProto from "./roll-proto";
import { startRoll, useRoll } from "./roll-state";

const SEATS = [
    { name: "You", hue: "#34d399", side: 1 },
    { name: "Opponent", hue: "#fb7185", side: -1 },
] as const;
const roll = () => 1 + Math.floor(Math.random() * 20);

export default function DiceBench() {
    const scene = useRoll() !== null;
    const [throwNo, setThrowNo] = useState(0);
    const [values, setValues] = useState<[number, number]>([17, 6]);
    const again = useCallback(() => {
        const mine = roll();
        const theirs = roll();
        setValues([mine, theirs === mine ? (mine % 20) + 1 : theirs]);
        setThrowNo((n) => n + 1);
    }, []);
    const btn =
        "rounded-full bg-[#ffe45c] px-4 py-2 text-sm font-semibold text-black";
    return (
        <div className="relative flex-1 bg-surface-base px-4 py-8 text-text">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
                <h1 className="text-xl font-semibold">
                    Twenty-sided die: four side by side
                </h1>
                <button type="button" className={btn} onClick={again}>
                    roll all again
                </button>
            </div>
            <div
                className="mx-auto mt-8 grid max-w-6xl grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4"
                style={{ visibility: scene ? "hidden" : undefined }}
            >
                {DIE_VARIANTS.map((v) => (
                    <div
                        key={v.key}
                        data-dice-column={v.key}
                        className="flex flex-col items-center gap-8 rounded-lg border border-[var(--hairline-strong)] bg-[#0e1014] pb-6 pt-4"
                    >
                        <div className="text-sm font-semibold">{v.label}</div>
                        {SEATS.map((s, i) => (
                            <Die
                                key={`${s.name}-${throwNo}`}
                                variant={v.key}
                                value={values[i]}
                                hue={s.hue}
                                side={s.side}
                                delay={i * 180}
                                lit={values[i] > values[1 - i]}
                                size={104}
                            />
                        ))}
                        <button
                            type="button"
                            className={btn}
                            onClick={() => {
                                setDieVariant(v.key);
                                startRoll();
                            }}
                        >
                            see it in the scene
                        </button>
                    </div>
                ))}
            </div>
            <RollProto me="You" them="Chandra Nalaar" />
        </div>
    );
}
