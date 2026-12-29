// PROTOTYPE — throwaway. What the deck asks of each colour, in mana symbols of
// its costs, against the sources that make it.
import { cn } from "~/lib/utils";
import { ColorMark } from "./curve-shared";
import { COLOR_BG, COLOR_NAME, type DeckModel } from "./deck-model";

export default function CurveColors({
    model,
    bars = false,
    gold = false,
}: {
    model: DeckModel;
    /** Draw each colour's share of the symbols. */
    bars?: boolean;
    /** The curve beside it paints multicolour cards gold: say so. */
    gold?: boolean;
}) {
    const most = Math.max(1, ...model.mana.map((m) => m.pips));
    return (
        <>
            <table className="w-full type-secondary tabular-nums">
                <thead>
                    <tr className="h-7 text-text-muted">
                        <th
                            className="text-left type-panel-title text-parchment"
                            colSpan={bars ? 2 : 1}
                        >
                            Colours
                        </th>
                        <th className="w-20 text-right font-normal">Symbols</th>
                        <th className="w-20 text-right font-normal">Sources</th>
                    </tr>
                </thead>
                <tbody>
                    {model.mana.map((m) => (
                        <tr key={m.color} className="h-8">
                            <td>
                                <span className="flex items-center gap-2 pr-4 text-text">
                                    <ColorMark color={m.color} />
                                    <span aria-hidden>
                                        {COLOR_NAME[m.color]}
                                    </span>
                                </span>
                            </td>
                            {bars && (
                                <td className="w-28">
                                    <span
                                        className={cn(
                                            "block h-2 rounded-r-sm",
                                            COLOR_BG[m.color]
                                        )}
                                        style={{
                                            width: `${(m.pips / most) * 100}%`,
                                        }}
                                    />
                                </td>
                            )}
                            <td className="text-right text-parchment">
                                {m.pips}
                            </td>
                            <td className="text-right text-parchment">
                                {m.sources}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {gold && model.spells.some((r) => r.color === "M") && (
                <p className="flex h-8 items-center gap-2 type-secondary text-text-muted">
                    <span aria-hidden>
                        <ColorMark color="M" />
                    </span>
                    Multicolour cards
                </p>
            )}
        </>
    );
}
