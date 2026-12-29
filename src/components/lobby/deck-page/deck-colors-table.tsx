import ColorMark from "~/components/cards/color-mark";
import { DECK_COLOR_BG, DECK_COLOR_NAME } from "~/lib/deck-page/deckPageLabels";
import type { DeckManaDemand } from "~/lib/deck-page/deckPageModel";
import type { DeckColorKey } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";

/** What the deck asks of each colour, in mana SYMBOLS of its costs (never in
 *  cards), against the sources that make it. */
export default function DeckColorsTable({
    mana,
}: {
    mana: readonly DeckManaDemand[];
}) {
    const most = Math.max(1, ...mana.map((m) => m.pips));
    return (
        <table
            aria-label="Colours"
            className="w-full type-secondary tabular-nums"
        >
            <thead>
                <tr className="h-5 text-text-muted">
                    <th
                        className="text-left type-panel-title text-parchment"
                        colSpan={2}
                    >
                        Colours
                    </th>
                    <th className="w-16 text-right font-normal">Symbols</th>
                    <th className="w-16 text-right font-normal">Sources</th>
                </tr>
            </thead>
            <tbody>
                {mana.map((m) => {
                    const color = m.color as DeckColorKey;
                    return (
                        <tr key={color} className="h-5">
                            <td>
                                <span className="flex items-center gap-2 pr-4 text-text">
                                    <ColorMark color={color} />
                                    <span aria-hidden>
                                        {DECK_COLOR_NAME[color]}
                                    </span>
                                </span>
                            </td>
                            <td className="w-28">
                                <span
                                    className={cn(
                                        "block h-2 rounded-r-sm",
                                        DECK_COLOR_BG[color]
                                    )}
                                    style={{
                                        width: `${(m.pips / most) * 100}%`,
                                    }}
                                />
                            </td>
                            <td className="text-right text-parchment">
                                {m.pips}
                            </td>
                            <td className="text-right text-parchment">
                                {m.sources}
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}
